import { useState } from 'react';
import cn from 'clsx';
import { Icon } from '../icon';
import { Badge } from '../kit';
import type { ReactNode } from 'react';

export function SideTitle({
  children,
  tools
}: {
  children: ReactNode;
  tools?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex h-8 shrink-0 items-center gap-0.5 pr-2 pl-5 pointer-coarse:h-11'>
      <h2 className='min-w-0 flex-1 truncate text-xs font-semibold'>{children}</h2>
      {tools}
    </div>
  );
}

/** A part of the side bar that folds. Only the open ones share the height. */
export function Section({
  title,
  count,
  tools,
  children,
  start = true,
  grow = true,
  className
}: {
  title: string;
  count?: number;
  tools?: ReactNode;
  children: ReactNode;
  start?: boolean;
  grow?: boolean;
  className?: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(start);
  return (
    <section
      className={cn(
        'group/section flex min-h-0 flex-col border-t border-(--v-line) first-of-type:border-t-0',
        open && grow ? 'flex-1' : 'shrink-0'
      )}
    >
      <div className='flex h-7 shrink-0 items-center pr-2 pointer-coarse:h-9'>
        <button
          type='button'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='flex h-full min-w-0 flex-1 items-center gap-0.5 pl-1 text-left text-xs font-semibold'
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} />
          <span className='truncate'>{title}</span>
          {!!count && <Badge className='ml-2 bg-(--v-button)! text-(--v-fg)!'>{count}</Badge>}
        </button>
        {open && (
          <div className='flex opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 pointer-coarse:opacity-100'>
            {tools}
          </div>
        )}
      </div>
      {open && (
        <div className={cn('thin-scrollbar min-h-0 overflow-y-auto', grow && 'flex-1', className)}>
          {children}
        </div>
      )}
    </section>
  );
}
