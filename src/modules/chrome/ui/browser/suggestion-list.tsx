import cn from 'clsx';
import { Favicon } from './favicon';
import { Icon } from '../icon';
import type { Suggestion } from '../../engine/suggest';

const Mark = ({ item }: { item: Suggestion }): React.JSX.Element =>
  item.kind === 'search' ? (
    <Icon name='search' size={20} />
  ) : item.kind === 'calc' ? (
    <Icon name='calculate' size={20} />
  ) : item.kind === 'open' ? (
    <Icon name='public' size={20} />
  ) : item.kind === 'history' && item.detail === 'Google Search' ? (
    <Icon name='history' size={20} />
  ) : (
    <Favicon url={item.url} icon={item.icon} size={20} />
  );

/** Splits a suggestion into what was typed and what Google adds, which stands in bold. */
function Completed({ text, typed }: { text: string; typed: string }): React.JSX.Element {
  const start = typed.trim().toLowerCase();
  if (!start || !text.toLowerCase().startsWith(start)) return <>{text}</>;
  return (
    <>
      {text.slice(0, start.length)}
      <b className='font-semibold'>{text.slice(start.length)}</b>
    </>
  );
}

export function SuggestionList({
  id,
  items,
  typed,
  active,
  dense,
  onPick,
  onRefine,
  onActive
}: {
  id: string;
  items: Suggestion[];
  typed: string;
  active: number;
  /** One line each, for a mouse. */
  dense?: boolean;
  onPick: (item: Suggestion) => void;
  /** Puts the words into the field without searching yet. */
  onRefine?: (text: string) => void;
  onActive?: (index: number) => void;
}): React.JSX.Element {
  return (
    <ul id={id} role='listbox' aria-label='Suggestions'>
      {items.map((item, i) => (
        <li
          key={`${item.kind}${item.url}`}
          id={`${id}-${i}`}
          role='option'
          aria-selected={i === active}
          onPointerMove={() => onActive?.(i)}
          className={cn('flex items-center', i === active && 'bg-black/6 dark:bg-white/10')}
        >
          <button
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(item)}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-4 text-left',
              dense ? 'h-10 px-4 text-[14px]' : 'min-h-14 py-2 pl-5 text-base'
            )}
          >
            <span className='grid size-5 shrink-0 place-items-center text-[#5f6368] dark:text-[#9aa0a6]'>
              <Mark item={item} />
            </span>
            <span className={cn('min-w-0 flex-1', dense && 'flex items-baseline gap-2')}>
              <span
                className={cn(
                  'truncate',
                  dense ? '' : 'block',
                  item.kind === 'open' && 'text-[#0b57d0] dark:text-[#a8c7fa]'
                )}
              >
                {item.kind === 'search' ? <Completed text={item.title} typed={typed} /> : item.title}
              </span>
              {item.detail && (dense || item.kind !== 'search') && (
                <span
                  className={cn(
                    'truncate text-[#5f6368] dark:text-[#9aa0a6]',
                    dense ? "shrink before:mr-2 before:content-['-']" : 'block text-[13px]',
                    (item.kind === 'site' || item.kind === 'bookmark' || item.kind === 'history') &&
                      item.detail !== 'Google Search' &&
                      'text-[#0b57d0] dark:text-[#a8c7fa]'
                  )}
                >
                  {item.detail}
                </span>
              )}
            </span>
          </button>
          {onRefine && item.kind === 'search' && (
            <button
              tabIndex={-1}
              aria-label={`Edit "${item.title}"`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onRefine(item.title)}
              className='grid size-14 shrink-0 place-items-center text-[#5f6368] dark:text-[#9aa0a6]'
            >
              <Icon name='north_west' size={20} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
