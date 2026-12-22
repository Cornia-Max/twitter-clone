import { useLayoutEffect, useRef } from 'react';
import cn from 'clsx';
import { Spinner } from '@/ui/spinner';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { IconButton, XButton } from './button';
import type { ReactNode } from 'react';

/** The bar that stays on top of a screen. */
export function PageHeader({
  title,
  subtitle,
  back = true,
  centered,
  children,
  below
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: boolean;
  /** Title in the middle, as on the phone's page of a post. */
  centered?: boolean;
  /** Buttons on the right. */
  children?: ReactNode;
  /** Tabs and the like. */
  below?: ReactNode;
}): React.JSX.Element {
  const { close } = useNav();
  return (
    <header
      className={cn(
        'sticky top-0 z-20 bg-(--x-glass) backdrop-blur-md',
        below && 'border-b border-(--x-line)'
      )}
    >
      <div className='flex h-[53px] items-center gap-5 px-2'>
        {back && (
          <IconButton label='Back' onClick={close} className='ml-1'>
            <Icon name='back' />
          </IconButton>
        )}
        <div
          className={cn(
            'min-w-0 flex-1',
            !back && 'pl-2',
            centered && 'pointer-events-none absolute inset-x-16'
          )}
        >
          <h2
            className={cn(
              'flex items-center gap-1 truncate leading-6 font-bold',
              centered ? 'justify-center text-[17px]' : 'text-xl'
            )}
          >
            {title}
          </h2>
          {subtitle && <p className='truncate text-[13px] leading-4 text-(--x-dim)'>{subtitle}</p>}
        </div>
        {children && <div className='ml-auto flex items-center gap-1 pr-2'>{children}</div>}
      </div>
      {below}
    </header>
  );
}

export interface XTab<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  /** The words are only for screen readers. */
  iconOnly?: boolean;
  /** Tapping the tab that is already open does something: a small arrow says so. */
  opens?: boolean;
}
/** Underlined tabs. They share the width when there is room and scroll sideways when there is not. */
export function XTabs<T extends string>({
  tabs,
  value,
  onChange,
  label
}: {
  tabs: XTab<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}): React.JSX.Element {
  const row = useRef<HTMLDivElement>(null);
  const phone = useNav().layout === 'narrow';
  useLayoutEffect(() => {
    const strip = row.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-selected=true]');
    if (strip && chosen && strip.scrollWidth > strip.clientWidth)
      strip.scrollTo({
        left: chosen.offsetLeft - strip.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2
      });
  }, [value]);
  return (
    <div
      ref={row}
      role='tablist'
      aria-label={label}
      className='no-scrollbar flex min-w-0 flex-1 overflow-x-auto'
    >
      {tabs.map(({ id, label: text, icon, iconOnly, opens }) => (
        <button
          key={id}
          type='button'
          role='tab'
          aria-selected={id === value}
          aria-label={iconOnly ? text : undefined}
          title={iconOnly ? text : undefined}
          onClick={() => onChange(id)}
          className={cn(
            'group flex h-[53px] min-w-fit flex-1 shrink-0 justify-center px-4 transition-colors duration-200 hover:bg-(--x-press) focus-visible:-outline-offset-2',
            id === value ? 'font-bold' : 'font-medium text-(--x-dim)'
          )}
        >
          <span className='relative flex h-full items-center gap-1.5 whitespace-nowrap'>
            {icon}
            {!iconOnly && text}
            {opens && id === value && <Icon name='chevronDown' size={13} />}
            {id === value && (
              <span
                className={cn(
                  'absolute bottom-0 left-1/2 w-full -translate-x-1/2 rounded-full',
                  phone ? 'h-[3px] bg-(--x-text)' : 'h-1 min-w-14 bg-(--x-accent)'
                )}
              />
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

export const Loading = ({ className }: { className?: string }): React.JSX.Element => (
  <div className={cn('grid place-items-center py-10', className)}>
    <Spinner size={26} strokeWidth={4} variant='ring' color='var(--x-accent)' label='Loading' />
  </div>
);

/** X's big, left-aligned "nothing here" text. */
export function Empty({
  title,
  children,
  action
}: {
  title: string;
  children?: ReactNode;
  action?: { label: string; run: () => void };
}): React.JSX.Element {
  return (
    <div className='mx-auto my-8 max-w-[400px] px-8'>
      <h2 className='font-chirp text-[31px] leading-9 font-extrabold text-balance'>{title}</h2>
      {children && <p className='mt-2 text-(--x-dim)'>{children}</p>}
      {action && (
        <XButton look='accent' size='xl' className='mt-7' onClick={action.run}>
          {action.label}
        </XButton>
      )}
    </div>
  );
}

/** Something could not be reached. Never claims that it does not exist. */
export function Trouble({ text, retry }: { text: string; retry?: () => void }): React.JSX.Element {
  return (
    <div className='flex flex-col items-center gap-5 px-8 py-10 text-center text-(--x-dim)' role='status'>
      <p>{text}</p>
      {retry && (
        <XButton look='accent' onClick={retry}>
          Retry
        </XButton>
      )}
    </div>
  );
}
