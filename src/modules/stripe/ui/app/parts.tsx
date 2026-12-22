import cn from 'clsx';
import { ChevronRight } from 'lucide-react';
import { day, time } from '../kit/format';
import type { ReactNode } from 'react';

export const PILL = 'inline-flex h-[22px] items-center rounded px-1.5 text-[13px] font-medium';
export const GREEN = 'bg-[#d7f7c2] text-[#05690d]';
export const atTime = (at: number): string => `${day(at)} at ${time(at)}`;

/** A row that opens something, with a hairline that starts at the text. */
export function Row({
  onClick,
  children,
  className
}: {
  onClick: () => void;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 border-b border-[#d8dee4] py-3.5 text-left active:bg-[#f7f8fa]',
        className
      )}
    >
      <span className='min-w-0 flex-1'>{children}</span>
      <ChevronRight size={22} strokeWidth={1.8} className='shrink-0 text-[#687385]' />
    </button>
  );
}

export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  compact
}: {
  tabs: readonly T[];
  value: T;
  onChange: (tab: T) => void;
  compact?: boolean;
}): React.JSX.Element {
  return (
    <div role='tablist' className='flex shrink-0 border-b border-[#ebeef1] px-1 shadow-[0_2px_4px_#0000000a]'>
      {tabs.map((tab) => (
        <button
          key={tab}
          type='button'
          role='tab'
          aria-selected={tab === value}
          onClick={() => onChange(tab)}
          className={cn(
            'relative h-11 flex-1 font-medium',
            compact ? 'text-[13px]' : 'text-[15px]',
            tab === value ? 'text-[#635bff]' : 'text-[#687385]'
          )}
        >
          {tab}
          {tab === value && <span className='absolute inset-x-0 -bottom-px h-0.5 bg-[#635bff]' />}
        </button>
      ))}
    </div>
  );
}

export const None = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <p className='px-8 py-16 text-center text-[15px] leading-6 text-[#687385]'>{children}</p>
);

/** How many rows of a long list are on screen; grows from a button at its end. */
export const More = ({
  hidden,
  onClick
}: {
  hidden: number;
  onClick: () => void;
}): React.JSX.Element | null =>
  hidden > 0 ? (
    <button type='button' onClick={onClick} className='h-14 w-full text-[15px] font-medium text-[#635bff]'>
      Show more
    </button>
  ) : null;
