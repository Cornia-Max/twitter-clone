import { useId, useState } from 'react';
import cn from 'clsx';
import { Check, Copy, Info, TriangleAlert, X } from 'lucide-react';
import { os } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import css from '../theme.module.css';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';

export const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-(--blue)';

export function useTheme(): string {
  const dark = os.use((s) => s.theme) === 'dark';
  return cn(css.cloudflare, dark ? cn(css.cloudflareDark, 'dark') : 'light');
}

const LOOK = {
  primary: 'bg-(--blue) text-white hover:brightness-110',
  secondary: 'border border-(--line) bg-(--card) text-(--ink) shadow-xs hover:bg-(--hover)',
  ghost: 'text-(--soft) hover:bg-(--hover)',
  danger: 'bg-[#dc2626] text-white hover:brightness-110',
  link: 'px-0! text-(--blue-ink) hover:underline'
};

export function Button({
  look = 'secondary',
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
        'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium whitespace-nowrap disabled:opacity-50',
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

const FIELD =
  'h-9 w-full min-w-0 rounded-lg border bg-(--card) px-3 text-base text-(--ink) shadow-xs outline-none placeholder:text-(--faint) focus:border-(--blue) focus:ring-1 focus:ring-(--blue) disabled:opacity-60 @md:text-sm';

export const Input = ({
  invalid,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }): React.JSX.Element => (
  <input
    aria-invalid={invalid || undefined}
    className={cn(FIELD, invalid ? 'border-(--red)' : 'border-(--edge)', className)}
    {...rest}
  />
);

export const Select = ({
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement>): React.JSX.Element => (
  <select className={cn(FIELD, 'border-(--edge) px-2', className)} {...rest} />
);

export function Field({
  label,
  hint,
  error,
  className,
  children
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  children: (id: string) => ReactNode;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className={cn('grid content-start gap-1.5', className)}>
      <label htmlFor={id} className='text-sm font-medium'>
        {label}
      </label>
      {children(id)}
      {(error || hint) && (
        <p
          role={error ? 'alert' : undefined}
          className={cn('text-xs leading-5', error ? 'text-(--red)' : 'text-(--muted)')}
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
  cloud
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  /** The orange proxy switch. */
  cloud?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        focus,
        'relative h-5 w-9 shrink-0 rounded-full transition-colors',
        on ? (cloud ? 'bg-(--orange)' : 'bg-(--blue)') : 'bg-(--faint)'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform',
          on && 'translate-x-4'
        )}
      />
    </button>
  );
}

/** The cloud that stands for "goes through our network". */
export const Cloud = ({ on, size = 26 }: { on: boolean; size?: number }): React.JSX.Element => (
  <svg viewBox='0 0 40 20' width={size} height={size / 2} aria-hidden className='shrink-0'>
    <path
      d='M7 19a6 6 0 0 1-.6-11.9A9.5 9.5 0 0 1 24.4 5a7 7 0 0 1 8.3 5.2A4.6 4.6 0 0 1 34 19Z'
      fill={on ? '#f6821f' : 'var(--faint)'}
    />
  </svg>
);

export const Card = ({
  className,
  children
}: {
  className?: string;
  children: ReactNode;
}): React.JSX.Element => (
  <section className={cn('rounded-xl border border-(--line) bg-(--card)', className)}>{children}</section>
);

export function Setting({
  title,
  text,
  children,
  side
}: {
  title: string;
  text: ReactNode;
  children?: ReactNode;
  side?: ReactNode;
}): React.JSX.Element {
  return (
    <Card className='p-5'>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div className='min-w-0 flex-1 basis-64'>
          <h2 className='text-base font-semibold'>{title}</h2>
          <div className='mt-1 text-sm leading-6 text-(--muted)'>{text}</div>
        </div>
        {side}
      </div>
      {children && <div className='mt-4'>{children}</div>}
    </Card>
  );
}

export const Pill = ({
  tone = 'plain',
  children
}: {
  tone?: 'plain' | 'good' | 'wait' | 'bad' | 'blue';
  children: ReactNode;
}): React.JSX.Element => (
  <span
    className={cn(
      'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
      {
        'bg-(--chosen)': tone === 'plain',
        'bg-(--good-soft) text-(--good)': tone === 'good',
        'bg-(--amber-soft) text-(--amber-ink)': tone === 'wait',
        'bg-(--red-soft) text-(--red)': tone === 'bad',
        'bg-(--blue-soft) text-(--blue-ink)': tone === 'blue'
      }
    )}
  >
    {children}
  </span>
);

export function Note({
  kind = 'info',
  children
}: {
  kind?: 'info' | 'warning' | 'error';
  children: ReactNode;
}): React.JSX.Element {
  const Icon = kind === 'info' ? Info : TriangleAlert;
  return (
    <div
      role={kind === 'error' ? 'alert' : undefined}
      className={cn('flex gap-3 rounded-lg border p-3.5 text-sm leading-6', {
        'border-(--line) bg-(--blue-soft)': kind === 'info',
        'border-(--amber-line) bg-(--amber-soft) text-(--amber-ink)': kind === 'warning',
        'border-(--red)/30 bg-(--red-soft) text-(--red)': kind === 'error'
      })}
    >
      <Icon size={17} className='mt-0.5 shrink-0' />
      <div className='min-w-0 flex-1'>{children}</div>
    </div>
  );
}

export function CopyLine({ value, label }: { value: string; label: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <span className='flex min-w-0 items-center gap-2 rounded-lg border border-(--line) bg-(--page) px-3 py-2 font-(family-name:--mono) text-[13px]'>
      <span className='min-w-0 flex-1 break-all'>{value}</span>
      <button
        type='button'
        aria-label={label}
        className={cn(focus, 'rounded p-1 text-(--muted) hover:text-(--ink)')}
        onClick={() => {
          void copyText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  action,
  danger,
  busy,
  disabled,
  onAction
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  action?: string;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onAction?: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <Dialog
      open
      onClose={onClose}
      label={title}
      className={cn(
        theme,
        '@container flex max-h-full w-full max-w-lg flex-col rounded-xl border border-(--line) bg-(--card) shadow-2xl'
      )}
    >
      <form
        className='flex min-h-0 flex-col'
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !disabled) onAction?.();
        }}
      >
        <header className='flex items-center justify-between gap-4 px-5 pt-5'>
          <h2 className='text-lg font-semibold'>{title}</h2>
          <button
            type='button'
            aria-label='Close'
            onClick={onClose}
            className={cn(focus, 'rounded p-1 text-(--muted)')}
          >
            <X size={18} />
          </button>
        </header>
        <div className='grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto p-5 text-sm leading-6'>
          {children}
        </div>
        <footer className='flex justify-end gap-2 border-t border-(--line) px-5 py-4'>
          <Button onClick={onClose}>{action ? 'Cancel' : 'Close'}</Button>
          {action && (
            <Button type='submit' look={danger ? 'danger' : 'primary'} busy={busy} disabled={disabled}>
              {action}
            </Button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}

export const payLook = {
  list: 'divide-y divide-(--line) overflow-hidden rounded-lg border border-(--line)',
  row: 'px-3 py-2.5 hover:bg-(--hover)',
  rowSelected: 'bg-(--blue-soft)',
  radio: 'size-4 shrink-0 accent-(--blue)',
  title: 'text-sm font-medium',
  detail: 'text-xs text-(--muted)',
  add: 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm font-medium text-(--blue-ink) hover:bg-(--hover)'
};

export const longDay = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });
