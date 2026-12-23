import { useId } from 'react';
import cn from 'clsx';
import { CircleHelp } from 'lucide-react';
import { openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import css from '../theme.module.css';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

export { css };
export const focus =
  'outline-none focus-visible:ring-2 focus-visible:ring-(--teal) focus-visible:ring-offset-1';

const LOOK = {
  orange: 'bg-(--orange) text-white hover:bg-(--orange-hover)',
  red: 'bg-linear-to-b from-[#f04a31] to-[#dd3a28] text-white hover:brightness-105',
  grey: 'border border-[#c9c9c9] bg-linear-to-b from-white to-[#ececec] text-(--muted) hover:to-[#e2e2e2]',
  plain: 'text-(--teal-ink) hover:underline'
};

export function Button({
  look = 'grey',
  busy,
  disabled,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: keyof typeof LOOK;
  busy?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        focus,
        'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[3px] px-4 text-xs font-bold tracking-wide whitespace-nowrap uppercase disabled:opacity-45',
        LOOK[look],
        className
      )}
      {...rest}
    >
      {busy && <Spinner size={14} />}
      {children}
    </button>
  );
}

export function Input({
  invalid,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }): React.JSX.Element {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        focus,
        'h-10 w-full min-w-0 rounded-[3px] border bg-white px-3 text-base text-(--ink) placeholder:text-(--faint) disabled:bg-(--panel) @md:text-sm',
        invalid ? 'border-(--red)' : 'border-[#cccccc]',
        className
      )}
      {...rest}
    />
  );
}

export const Select = ({
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>): React.JSX.Element => (
  <select
    className={cn(
      focus,
      'h-10 rounded-[3px] border border-[#cccccc] bg-white px-2 text-sm text-(--ink)',
      className
    )}
    {...rest}
  />
);

export function Field({
  label,
  error,
  hint,
  children
}: {
  label: string;
  error?: string | null;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className='grid gap-1.5'>
      <label htmlFor={id} className='text-sm font-bold text-(--muted)'>
        {label}
      </label>
      {children(id)}
      {(error || hint) && (
        <p
          role={error ? 'alert' : undefined}
          className={cn('text-[13px] leading-5', error ? 'text-(--red)' : 'text-(--muted)')}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Switch({
  on,
  onChange,
  label,
  caption,
  disabled
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  /** Small capitals under the switch, as in the panel. */
  caption?: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <span className='inline-grid justify-items-center gap-1'>
      <button
        type='button'
        role='switch'
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn(
          focus,
          'relative h-5.5 w-10 rounded-full transition-colors disabled:opacity-50',
          on ? 'bg-(--teal)' : 'bg-[#dcdcdc]'
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0.5 size-4.5 rounded-full bg-white shadow transition-transform',
            on && 'translate-x-4.5'
          )}
        />
      </button>
      {caption && (
        <span className={cn('text-[10px] font-bold uppercase', on ? 'text-(--teal-ink)' : 'text-(--muted)')}>
          {caption}
        </span>
      )}
    </span>
  );
}

/** Grey label with an arrow cut into its left edge, at the head of every section. */
export function Tag({ children, help }: { children: ReactNode; help?: string }): React.JSX.Element {
  return (
    <span className='flex items-center gap-4'>
      <span
        className='bg-[#a7a9ac] py-1 pr-3 pl-4 text-xs text-white uppercase'
        style={{ clipPath: 'polygon(0 0,100% 0,100% 100%,0 100%,6px 50%)' }}
      >
        {children}
      </span>
      {help && (
        <button
          type='button'
          aria-label='Help'
          title='Help'
          onClick={() => openUrl(help)}
          className={cn(focus, 'rounded-full text-(--muted) hover:text-(--teal-ink)')}
        >
          <CircleHelp size={20} />
        </button>
      )}
    </span>
  );
}

export const Logo = ({ light, size = 24 }: { light?: boolean; size?: number }): React.JSX.Element => (
  <span className='flex items-center gap-2'>
    <BrandLogo brand='namecheap' size={size} />
    <span className={cn('text-xl font-bold tracking-tight', light ? 'text-white' : 'text-(--muted)')}>
      namecheap
    </span>
  </span>
);

export function Notice({
  kind = 'info',
  children
}: {
  kind?: 'info' | 'error' | 'good' | 'warning';
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      role={kind === 'error' ? 'alert' : undefined}
      className={cn('border-l-4 px-4 py-3 text-sm leading-6 wrap-anywhere', {
        'border-(--teal) bg-(--teal-soft)': kind === 'info',
        'border-(--red) bg-[#fdeeec] text-[#a32a1b]': kind === 'error',
        'border-(--green) bg-[#eef7ec] text-[#2f6a21]': kind === 'good',
        'border-[#f5a623] bg-[#fff7e6] text-[#7a5200]': kind === 'warning'
      })}
    >
      {children}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  action,
  onAction,
  busy,
  disabled
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  action?: string;
  onAction?: () => void;
  busy?: boolean;
  disabled?: boolean;
}): React.JSX.Element | null {
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      backdropClassName='bg-black/50'
      className={cn(
        css.namecheap,
        '@container flex max-h-full w-full max-w-lg flex-col rounded bg-white shadow-2xl'
      )}
    >
      <form
        className='flex min-h-0 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !disabled) onAction?.();
        }}
      >
        <h2 className='border-b-2 border-(--teal) px-6 py-4 text-xl font-light text-(--muted)'>{title}</h2>
        <div className='min-h-0 flex-1 overflow-y-auto p-6 text-sm leading-6'>{children}</div>
        <div className='flex justify-end gap-3 border-t border-(--hair) px-6 py-4'>
          <Button onClick={onClose}>{action ? 'Cancel' : 'Close'}</Button>
          {action && (
            <Button type='submit' look='red' busy={busy} disabled={disabled}>
              {action}
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export const payLook = {
  list: 'divide-y divide-(--hair) border border-(--line) rounded-[3px] overflow-hidden',
  row: 'px-4 py-3 hover:bg-(--panel)',
  rowSelected: 'bg-(--teal-soft)',
  radio: 'size-4 shrink-0 accent-(--teal-ink)',
  title: 'text-sm font-bold text-(--ink)',
  detail: 'text-[13px] text-(--muted)',
  add: 'flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-bold text-(--teal-ink) hover:bg-(--panel)'
};

export const PANEL = 'https://ap.www.namecheap.com';
export const SHOP = 'https://www.namecheap.com';
