import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { ring } from '../kit/controls';
import { useNav } from '../nav';
import type { ReactNode } from 'react';

/** Menu of a settings area beside its page; above it on narrow screens. */
export function SettingsFrame({
  title,
  items,
  active,
  children
}: {
  title: string;
  items: { id: string; label: string; to: string }[];
  active: string;
  children: ReactNode;
}): React.JSX.Element {
  const { go } = useNav();
  const chosen = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const row = chosen.current?.parentElement;
    if (row && chosen.current) row.scrollLeft = chosen.current.offsetLeft - row.offsetLeft - 16;
  }, [active]);
  return (
    <>
      <h1 className='text-2xl leading-8 font-semibold tracking-[-0.04em] @3xl:text-[32px] @3xl:leading-10'>
        {title}
      </h1>
      <div className='mt-5 grid gap-6 @3xl:mt-8 @3xl:grid-cols-[200px_minmax(0,1fr)] @3xl:gap-10'>
        <nav
          aria-label={title}
          className='-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 @3xl:mx-0 @3xl:block @3xl:space-y-1 @3xl:p-0'
        >
          {items.map((item) => (
            <button
              key={item.id}
              type='button'
              ref={item.id === active ? chosen : undefined}
              aria-current={item.id === active ? 'page' : undefined}
              onClick={() => go(item.to)}
              className={cn(
                ring,
                'h-9 shrink-0 rounded-md px-3 text-left whitespace-nowrap @3xl:block @3xl:w-full',
                item.id === active
                  ? 'bg-(--chosen) font-medium'
                  : 'text-(--muted) hover:bg-(--hover) hover:text-(--ink)'
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className='grid min-w-0 content-start gap-6'>{children}</div>
      </div>
    </>
  );
}
