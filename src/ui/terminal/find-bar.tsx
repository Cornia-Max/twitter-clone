import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowDown, ArrowUp, CaseSensitive, Regex, WholeWord, X } from 'lucide-react';
import { findInTerminal } from './search';
import type { TerminalScreen } from './screen';
import type { FindOptions, FindResult } from './search';

const TOGGLES = [
  { key: 'caseSensitive', label: 'Match Case', Icon: CaseSensitive },
  { key: 'wholeWord', label: 'Match Whole Word', Icon: WholeWord },
  { key: 'regex', label: 'Use Regular Expression', Icon: Regex }
] as const;

/** Find in the scrollback, like the find widget of VS Code's terminal. */
export function FindBar({
  screen,
  onClose
}: {
  screen: TerminalScreen;
  onClose: () => void;
}): React.JSX.Element {
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<FindOptions>({});
  const [result, setResult] = useState<FindResult>({ index: 0, total: 0 });
  const find = (text: string, next: FindOptions): void => setResult(findInTerminal(screen.term, text, next));

  useEffect(() => field.current?.focus(), []);

  const icon =
    'grid h-[22px] w-[22px] place-items-center rounded-[5px] hover:bg-[#5a5d5e4f] disabled:opacity-40';
  return (
    <div
      role='search'
      className='absolute top-0 right-4 z-20 flex items-center gap-1 rounded-b-[4px] border border-t-0 border-black/15 bg-[#f8f8f8] p-1 font-sans text-[13px] text-[#3b3b3b] shadow-[0_0_8px_2px_rgb(0_0_0/0.36)] dark:border-[#2b2b2b] dark:bg-[#202020] dark:text-[#cccccc]'
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className='flex h-6 items-center rounded-[2px] border border-[#cecece] bg-white pr-0.5 focus-within:border-[#0078d4] dark:border-[#3c3c3c] dark:bg-[#313131]'>
        <input
          ref={field}
          aria-label='Find'
          placeholder='Find'
          value={query}
          spellCheck={false}
          className='h-full w-32 bg-transparent px-1.5 outline-none @md:w-40'
          onChange={(event) => {
            setQuery(event.target.value);
            find(event.target.value, options);
          }}
          onKeyDown={(event) =>
            event.key === 'Enter' && find(query, { ...options, backwards: !event.shiftKey })
          }
        />
        {TOGGLES.map(({ key, label, Icon }) => (
          <button
            key={key}
            type='button'
            aria-label={label}
            title={label}
            aria-pressed={!!options[key]}
            className={cn(
              'grid h-5 w-5 place-items-center rounded-[3px] hover:bg-[#5a5d5e4f]',
              options[key] && 'bg-[#0078d466] outline-1 outline-[#2488db]'
            )}
            onClick={() => {
              const next = { ...options, [key]: !options[key] };
              setOptions(next);
              find(query, next);
            }}
          >
            <Icon size={15} strokeWidth={1.6} />
          </button>
        ))}
      </div>
      <span className={cn('min-w-16 px-1 text-[12px]', query && !result.total && 'text-[#f48771]')}>
        {result.total ? `${result.index} of ${result.total}` : 'No results'}
      </span>
      <button
        type='button'
        className={icon}
        aria-label='Previous Match'
        title='Previous Match (Enter)'
        disabled={!result.total}
        onClick={() => find(query, { ...options, backwards: true })}
      >
        <ArrowUp size={16} strokeWidth={1.6} />
      </button>
      <button
        type='button'
        className={icon}
        aria-label='Next Match'
        title='Next Match (Shift+Enter)'
        disabled={!result.total}
        onClick={() => find(query, options)}
      >
        <ArrowDown size={16} strokeWidth={1.6} />
      </button>
      <button type='button' className={icon} aria-label='Close' title='Close (Escape)' onClick={onClose}>
        <X size={16} strokeWidth={1.6} />
      </button>
    </div>
  );
}
