import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { BrainError } from '@/brain';
import { Markdown } from '@/ui/markdown';
import { answersItself, cited, knownOverview, writeOverview } from '../../search/overview';
import { Favicon } from '../browser/favicon';
import { Icon } from '../icon';
import { INK, LINE, SOFT } from './result-item';
import type { Overview } from '../../search/overview';
import type { Result } from '../../search/rank';

export const Sparkle = ({ size = 20 }: { size?: number }): React.JSX.Element => (
  <svg viewBox='0 0 24 24' width={size} height={size} aria-hidden>
    <path
      d='M12 1.5c.7 6 4.5 9.8 10.5 10.5-6 .7-9.8 4.5-10.5 10.5C11.3 16.5 7.5 12.7 1.5 12c6-.7 9.8-4.5 10.5-10.5z'
      fill='#3186ff'
    />
  </svg>
);

interface Turn {
  question?: string;
  overview: Overview;
}

/**
 * Written by Claude for a question or when asked to, from the pages found and nothing else. It says so, and every statement carries the
 * number of the page it comes from.
 */
export function OverviewBox({
  query,
  results,
  onOpen,
  open: always
}: {
  query: string;
  results: Result[];
  onOpen: (url: string) => void;
  /** AI Mode: starts by itself. */
  open?: boolean;
}): React.JSX.Element | null {
  const [turns, setTurns] = useState<Turn[]>(() => {
    const known = knownOverview(query);
    return known ? [{ overview: known }] : [];
  });
  const [writing, setWriting] = useState<{ question?: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [folded, setFolded] = useState(!always);
  const [next, setNext] = useState('');
  const job = useRef<AbortController>(null);
  const begun = useRef(false);
  useEffect(
    () => () => {
      job.current?.abort();
      begun.current = false;
    },
    []
  );

  const write = async (question?: string): Promise<void> => {
    job.current?.abort();
    const stop = new AbortController();
    job.current = stop;
    setError('');
    setWriting({ question, text: '' });
    const history = question
      ? turns.flatMap(({ question: asked, overview }) => [
          { role: 'user' as const, content: asked ?? query },
          { role: 'assistant' as const, content: overview.text }
        ])
      : undefined;
    try {
      const overview = await writeOverview(question ?? query, results, {
        signal: stop.signal,
        history,
        onDelta: (part) => setWriting((state) => state && { ...state, text: state.text + part })
      });
      if (stop.signal.aborted) return;
      setTurns((list) => [...list, { question, overview }]);
    } catch (problem) {
      if (stop.signal.aborted) return;
      setError(problem instanceof BrainError ? problem.message : 'The overview could not be written.');
    }
    setWriting(null);
  };

  const [itself] = useState(() => answersItself(query));
  const wanted = (always || itself) && results.length > 0;
  useEffect(() => {
    if (!wanted || begun.current || turns.length) return;
    begun.current = true;
    void write();
  });

  const busy = !!writing;
  if (!results.length) return null;
  if (!turns.length && !writing && !error)
    return (
      <div className='bg-white px-4 py-3 @3xl:mb-7 @3xl:bg-transparent @3xl:p-0 dark:bg-[#1f1f1f] @3xl:dark:bg-transparent'>
        <button
          onClick={() => void write()}
          className='flex h-12 w-full items-center gap-3 rounded-2xl bg-[#eef3fc] px-4 text-left font-google text-[15px] text-[#1f1f1f] hover:bg-[#e4ecfa] dark:bg-[#28323f] dark:text-[#e8eaed] dark:hover:bg-[#303c4c]'
        >
          <Sparkle />
          <span className='flex-1'>AI Overview</span>
          <span className='text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'>Generate</span>
        </button>
      </div>
    );

  const show = (question: string | undefined, text: string, overview?: Overview): React.JSX.Element => {
    const sources = cited({ text, sources: overview?.sources ?? results.slice(0, 8) });
    return (
      <div key={question ?? 'first'} className='pt-1'>
        {question && (
          <p className='my-4 ml-auto w-fit max-w-[85%] rounded-3xl rounded-tr-md bg-[#eff1f8] px-4 py-2.5 text-[15px] dark:bg-[#303134]'>
            {question}
          </p>
        )}
        <Markdown
          text={text.replace(/\s*\[(\d{1,2})\]/g, (whole, n: string) => {
            const source = (overview?.sources ?? results)[Number(n) - 1];
            return source ? ` [${n}](${source.url})` : whole;
          })}
          onLink={(url) => onOpen(url)}
          className='text-base leading-6 [&_a]:mx-0.5 [&_a]:inline-grid [&_a]:h-[18px] [&_a]:min-w-[18px] [&_a]:place-items-center [&_a]:rounded-full [&_a]:bg-[#e6eaf2] [&_a]:px-1 [&_a]:align-text-top [&_a]:text-[11px] [&_a]:font-medium [&_a]:text-[#444746] [&_a]:no-underline! dark:[&_a]:bg-[#3c4043] dark:[&_a]:text-[#c4c7c5]'
        />
        {!!overview && sources.length > 0 && (
          <ul className='mt-4 flex gap-2.5 overflow-x-auto pb-1'>
            {sources.map(({ n, source }) => (
              <li key={n} className='shrink-0'>
                <button
                  onClick={() => onOpen(source.url)}
                  className={cn(
                    'flex h-full w-56 flex-col gap-1.5 rounded-2xl border bg-white p-3 text-left dark:bg-[#1f1f1f]',
                    LINE
                  )}
                >
                  <span className='line-clamp-2 text-[13.5px] leading-[18px] font-medium'>
                    {source.title}
                  </span>
                  <span className={cn('mt-auto flex items-center gap-1.5 text-xs', SOFT)}>
                    <Favicon url={source.url} size={14} />
                    <span className='truncate'>{source.site}</span>
                    <span>· {n}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section
      aria-label='AI Overview'
      className={cn(
        'relative border-b bg-white px-4 pt-3 pb-4 font-google @3xl:mb-7 @3xl:rounded-2xl @3xl:border @3xl:px-5 dark:bg-[#1f1f1f]',
        LINE,
        INK
      )}
    >
      <h2 className='mb-2 flex items-center gap-2.5 text-[15px] font-medium'>
        <Sparkle /> AI Overview
        <span className='flex-1' />
        <span className={cn('text-xs font-normal', SOFT)}>Written by Claude</span>
      </h2>
      <div className={cn(folded && (!busy || itself) && 'relative max-h-52 overflow-hidden')}>
        {turns.map(({ question, overview }) => show(question, overview.text, overview))}
        {writing &&
          (writing.text ? (
            show(writing.question, writing.text)
          ) : (
            <div aria-live='polite' className='py-2'>
              {writing.question && (
                <p className='mb-3 ml-auto w-fit rounded-3xl rounded-tr-md bg-[#eff1f8] px-4 py-2.5 text-[15px] dark:bg-[#303134]'>
                  {writing.question}
                </p>
              )}
              <p className={cn('text-sm', SOFT)}>Reading {Math.min(results.length, 8)} pages...</p>
              {[95, 88, 62].map((width) => (
                <span
                  key={width}
                  className='mt-3 block h-3.5 animate-pulse rounded-full bg-[#e6eefc] dark:bg-[#2b3644]'
                  style={{ width: `${width}%` }}
                />
              ))}
            </div>
          ))}
        {folded && !busy && turns.length > 0 && (
          <div className='pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-white dark:from-[#1f1f1f]' />
        )}
      </div>
      {error && (
        <p className='py-2 text-sm'>
          {error}{' '}
          <button className='font-medium text-[#0b57d0] dark:text-[#a8c7fa]' onClick={() => void write()}>
            Try again
          </button>
        </p>
      )}
      {!busy && turns.length > 0 && (
        <>
          {folded ? (
            <button
              onClick={() => setFolded(false)}
              className='mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-[#e8eefb] text-sm font-medium text-[#001d35] dark:bg-[#303a49] dark:text-[#d3e3fd]'
            >
              Show more <Icon name='keyboard_arrow_down' size={20} />
            </button>
          ) : (
            <form
              className={cn('mt-4 flex h-12 items-center gap-2 rounded-full border pr-1.5 pl-5', LINE)}
              onSubmit={(event) => {
                event.preventDefault();
                if (!next.trim()) return;
                void write(next.trim());
                setNext('');
              }}
            >
              <input
                value={next}
                onChange={(event) => setNext(event.target.value)}
                aria-label='Ask a follow-up'
                placeholder='Ask anything'
                className='min-w-0 flex-1 bg-transparent text-[15px] outline-none'
              />
              <button
                aria-label='Ask'
                disabled={!next.trim()}
                className='grid size-9 place-items-center rounded-full bg-[#0b57d0] text-white disabled:bg-[#e6eaf2] disabled:text-[#8e918f] dark:disabled:bg-[#303134]'
              >
                <Icon name='arrow_upward' size={20} />
              </button>
            </form>
          )}
          <p className={cn('mt-3 text-xs', SOFT)}>
            AI answers can be wrong. This one uses only the pages it links to.
          </p>
        </>
      )}
      {busy && (
        <button
          className='mt-2 text-sm font-medium text-[#0b57d0] dark:text-[#a8c7fa]'
          onClick={() => {
            job.current?.abort();
            setWriting(null);
          }}
        >
          Stop
        </button>
      )}
    </section>
  );
}
