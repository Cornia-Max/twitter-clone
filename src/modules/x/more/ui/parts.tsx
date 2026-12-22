import { clock, useNow } from '@/kernel/clock';
import cn from 'clsx';
import { Icon, useNav } from '../../ui';
import type { IconName } from '../../ui/core/icons';
import type { ReactNode } from 'react';

/** A line of a settings list that opens something. */
export function LinkRow({
  title,
  text,
  icon,
  path,
  onClick,
  value,
  active,
  danger
}: {
  title: ReactNode;
  text?: ReactNode;
  icon?: IconName;
  path?: string;
  onClick?: () => void;
  /** What is chosen now, at the right. */
  value?: ReactNode;
  active?: boolean;
  danger?: boolean;
}): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <button
      type='button'
      aria-current={active ? 'page' : undefined}
      onClick={onClick ?? (() => path && navigate(path))}
      className={cn(
        'flex w-full items-center gap-4 px-4 py-3 text-left transition-colors duration-200 hover:bg-(--x-hover)',
        active && 'border-r-2 border-(--x-accent) bg-(--x-card)',
        danger && 'text-(--x-danger)'
      )}
    >
      {icon && <Icon name={icon} size={20} className='shrink-0 text-(--x-dim)' />}
      <span className='min-w-0 flex-1'>
        <span className='block'>{title}</span>
        {text && <span className='block text-[13px] leading-4 text-(--x-dim)'>{text}</span>}
      </span>
      {value !== undefined && <span className='max-w-[45%] truncate text-(--x-dim)'>{value}</span>}
      <Icon name='chevron' size={18} className='shrink-0 text-(--x-dim)' />
    </button>
  );
}

/** X's checkbox: a filled square with a tick, right of its text. */
export function CheckRow({
  title,
  text,
  checked,
  onChange,
  disabled,
  round
}: {
  title: ReactNode;
  text?: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
  /** One of several, instead of on or off. */
  round?: boolean;
}): React.JSX.Element {
  return (
    <label
      className={cn(
        'flex items-start gap-4 px-4 py-3',
        disabled ? 'opacity-50' : 'cursor-pointer transition-colors duration-200 hover:bg-(--x-hover)'
      )}
    >
      <span className='min-w-0 flex-1'>
        <span className='block'>{title}</span>
        {text && <span className='mt-0.5 block text-[13px] leading-4 text-(--x-dim)'>{text}</span>}
      </span>
      <input
        type={round ? 'radio' : 'checkbox'}
        className='peer sr-only'
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden
        className={cn(
          'mt-0.5 grid size-5 shrink-0 place-items-center border-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--x-accent)',
          round ? 'rounded-full' : 'rounded-[4px]',
          checked
            ? 'border-(--x-accent) bg-(--x-accent) text-(--x-on-accent)'
            : 'border-(--x-line-strong) text-transparent'
        )}
      >
        <Icon name='check' size={14} />
      </span>
    </label>
  );
}

export const Section = ({
  title,
  text,
  children
}: {
  title?: ReactNode;
  text?: ReactNode;
  children?: ReactNode;
}): React.JSX.Element => (
  <section className='border-b border-(--x-line) py-1 last:border-0'>
    {title && <h2 className='px-4 pt-3 pb-1 text-xl leading-6 font-extrabold'>{title}</h2>}
    {text && <p className='px-4 py-2 text-[13px] leading-4 text-(--x-dim)'>{text}</p>}
    {children}
  </section>
);

/** A box with a thin border, for dashboards. */
export const Card = ({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <div className={cn('rounded-2xl border border-(--x-line) p-4', className)}>{children}</div>
);

/** How far something is from a goal. */
export function Meter({
  value,
  max,
  tone
}: {
  value: number;
  max: number;
  tone?: string;
}): React.JSX.Element {
  const share = Math.min(1, max ? value / max : 0);
  return (
    <span className='block h-1 overflow-hidden rounded-full bg-(--x-field)'>
      <span
        className='block h-full rounded-full transition-[width] duration-500'
        style={{ width: `${share * 100}%`, background: tone ?? 'var(--x-accent)' }}
      />
    </span>
  );
}

/** Says who is really speaking. X itself has no such line; this world always does. */
export const SimLine = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <p className='text-center text-[12px] leading-4 text-(--x-dim)'>{children}</p>
);

export const Chip = ({
  on,
  children,
  onClick
}: {
  on?: boolean;
  children: ReactNode;
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    aria-pressed={!!on}
    onClick={onClick}
    className={cn(
      'h-8 shrink-0 rounded-full border px-4 text-[14px] font-bold transition-colors',
      on
        ? 'border-transparent bg-(--x-solid) text-(--x-on-solid)'
        : 'border-(--x-line-strong) hover:bg-(--x-press)'
    )}
  >
    {children}
  </button>
);

/** The time at every render, and a render at least this often. Skipping hours leaves no stale figures behind. */
export function useTime(everyMs: number): number {
  useNow(everyMs);
  return clock.now();
}
