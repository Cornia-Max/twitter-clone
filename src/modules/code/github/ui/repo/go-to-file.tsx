import { useRef, useState } from 'react';
import cn from 'clsx';
import { Popover } from '@/ui/popover';
import { usePage } from '../context';
import { Icon } from '../icon';
import { MENU } from '../kit';
import { at, useRepo } from './context';
import { fuzzy } from '../../../fuzzy';
import type { TreeFile } from '../../data/source';

export function GoToFile({
  files,
  ref_,
  className
}: {
  files: TreeFile[];
  ref_: string;
  className?: string;
}): React.JSX.Element {
  const { base } = useRepo();
  const { navigate } = usePage();
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const found = text.trim()
    ? fuzzy(
        files.map(({ path }) => path),
        text,
        12
      )
    : [];
  const go = (path?: string): void => {
    if (!path) return;
    setOpen(false);
    setText('');
    navigate(at(base, 'blob', ref_, path));
  };
  return (
    <div
      ref={box}
      className={cn(
        'flex h-8 min-w-0 items-center gap-2 rounded-md border border-(--c-line) px-2.5 text-(--c-fg2) focus-within:border-(--c-link) focus-within:ring-1 focus-within:ring-(--c-link)',
        className
      )}
    >
      <Icon name='search' />
      <input
        value={text}
        placeholder='Go to file'
        aria-label='Go to file'
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') go(found[active]);
          else if (event.key === 'Escape') setOpen(false);
          else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive((n) => (n + step + found.length) % Math.max(1, found.length));
          }
        }}
        className='min-w-0 flex-1 bg-transparent text-sm text-(--c-fg) outline-none placeholder:text-(--c-fg2)'
      />
      {open && text.trim() && (
        <Popover
          open
          anchor={box.current}
          matchWidth
          align='start'
          onClose={() => setOpen(false)}
          className={cn(MENU, 'max-h-80 max-w-[94cqw] overflow-y-auto')}
        >
          {found.length ? (
            found.map((path, i) => (
              <button
                key={path}
                type='button'
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => go(path)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-(--c-hover)',
                  i === active && 'bg-(--c-hover)'
                )}
              >
                <Icon name='file' className='text-(--c-fg2)' /> <span className='truncate'>{path}</span>
              </button>
            ))
          ) : (
            <p className='p-2 text-(--c-fg2)'>No matching file</p>
          )}
        </Popover>
      )}
    </div>
  );
}
