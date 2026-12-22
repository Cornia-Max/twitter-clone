import cn from 'clsx';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

/** One card of the form. Closed it says in a chip what is chosen in it. */
export function Section({
  title,
  chip,
  open,
  onToggle,
  children
}: {
  title: string;
  chip?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section aria-label={title} className='min-w-0 rounded-[3.5px] border border-(--rp-line) bg-(--rp-card)'>
      <h2>
        <button
          type='button'
          aria-expanded={open}
          onClick={onToggle}
          className='flex min-h-[46px] w-full items-center gap-2.5 px-3.5 text-left text-[15.75px] leading-6 font-semibold text-neutral-50 outline-none focus-visible:ring-2 focus-visible:ring-violet-500'
        >
          {title}
          {!open && chip && (
            <span className='min-w-0 truncate rounded-[3.5px] bg-(--rp-raised) px-[7px] py-[3.5px] text-xs leading-[17.5px] font-normal text-neutral-200'>
              {chip}
            </span>
          )}
          <ChevronDown
            size={16}
            aria-hidden
            className={cn('ml-auto shrink-0 text-neutral-400 transition-transform', open && 'rotate-180')}
          />
        </button>
      </h2>
      {open && <div className='grid grid-cols-1 gap-3.5 px-3.5 pb-3.5'>{children}</div>}
    </section>
  );
}

/** Two or more choices in one bordered strip. */
export function Segmented<T extends string | number>({
  label,
  value,
  onChange,
  items
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  items: { id: T; label: ReactNode; disabled?: boolean; title?: string }[];
}): React.JSX.Element {
  return (
    <div
      role='radiogroup'
      aria-label={label}
      className='inline-flex h-9 w-fit divide-x divide-(--rp-edge) overflow-hidden rounded-[3.5px] border border-(--rp-edge) @3xl:h-[30px]'
    >
      {items.map((item) => (
        <button
          key={item.id}
          type='button'
          role='radio'
          aria-checked={item.id === value}
          disabled={item.disabled}
          title={item.title}
          onClick={() => onChange(item.id)}
          className={cn(
            'px-3.5 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-inset disabled:opacity-35',
            item.id === value
              ? 'bg-neutral-500/20 text-neutral-50'
              : 'text-neutral-300 enabled:hover:bg-(--rp-hover)'
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
