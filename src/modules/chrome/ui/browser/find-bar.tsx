import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Icon } from '../icon';
import { FIND_CSS, stopFinding } from './find-in-page';
import { commandsOf, patchPage, usePage } from './page-state';

export function FindBar({
  tabId,
  wide,
  onClose
}: {
  tabId: string;
  wide: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const { find, kind } = usePage(tabId);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    return () => {
      stopFinding();
      patchPage(tabId, { find: undefined });
    };
  }, [tabId]);
  const run = (what: string, backwards = false): void => {
    const command = commandsOf(tabId).find;
    if (what) command?.(what, backwards);
    else {
      stopFinding();
      patchPage(tabId, { find: undefined });
    }
  };
  const result = text && find?.text === text ? find : undefined;
  return (
    <div
      role='search'
      className={cn(
        'z-10 flex items-center gap-1 bg-white font-google text-[#1f1f1f] dark:bg-[#282a2d] dark:text-[#e3e3e3]',
        wide
          ? 'absolute top-0 right-6 h-12 w-90 rounded-b-xl pr-1 pl-4 shadow-[0_2px_10px_rgb(0_0_0/0.3)]'
          : 'h-14 shrink-0 px-2'
      )}
    >
      <style>{FIND_CSS}</style>
      <input
        ref={input}
        value={text}
        placeholder='Find in page'
        aria-label='Find in page'
        enterKeyHint='search'
        onChange={(event) => {
          setText(event.target.value);
          run(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') run(text, event.shiftKey);
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
        }}
        className={cn('min-w-0 flex-1 bg-transparent outline-none', wide ? 'text-sm' : 'px-3 text-base')}
      />
      <span
        aria-live='polite'
        className={cn(
          'text-sm tabular-nums',
          result?.count === 0 ? 'text-[#b3261e] dark:text-[#f2b8b5]' : 'text-[#5f6368] dark:text-[#9aa0a6]'
        )}
      >
        {kind === 'deployment'
          ? 'Not possible here'
          : result
            ? result.at || !result.count
              ? `${result.at}/${result.count}`
              : result.count
            : ''}
      </span>
      {(['keyboard_arrow_up', 'keyboard_arrow_down', 'close'] as const).map((name) => (
        <button
          key={name}
          aria-label={{ keyboard_arrow_up: 'Previous', keyboard_arrow_down: 'Next', close: 'Close' }[name]}
          disabled={name !== 'close' && !result?.count}
          onClick={() => (name === 'close' ? onClose() : run(text, name === 'keyboard_arrow_up'))}
          className={cn(
            'grid place-items-center rounded-full disabled:opacity-35',
            wide ? 'size-9' : 'size-11'
          )}
        >
          <Icon name={name} size={wide ? 20 : 24} />
        </button>
      ))}
    </div>
  );
}
