import { useState } from 'react';
import cn from 'clsx';
import { Check, ChevronDown, Copy, X } from 'lucide-react';
import { copyText } from '@/ui/code-block';
import { Dialog } from '@/ui/dialog';
import { enterSubmits } from '@/ui/enter-submits';
import { Spinner } from '@/ui/spinner';
import type { ComponentProps, ReactNode } from 'react';
import type { CardFormAppearance } from '@/ui/card-form';
import type { PayWithAppearance } from '@/ui/pay-with';

/**
 * The console's colours. Everything in it is written for the dark look; in the light one the same steps of grey
 * are turned over. Dialogs and menus hang outside the page, so they carry this themselves.
 */
export const THEME = [
  '[--rp-page:#f2f5f9] [--rp-bar:#ffffff] [--rp-card:#ffffff] [--rp-field:#fefefe] [--rp-raised:#f4f5f6] [--rp-hover:rgb(55_65_81/0.08)] [--rp-picked:#efedff] [--rp-off:#c4c8cf]',
  '[--rp-line:#e2e4e8] [--rp-edge:#d8dbe0] [--rp-strong:#9ca3af] [--rp-accent:#5f4cfe] [--rp-accent-hover:#4d38f5]',
  '[--color-neutral-50:#000000] [--color-neutral-100:#0b0b0b] [--color-neutral-200:#1f2937] [--color-neutral-300:#374151] [--color-neutral-400:#4d4d4d] [--color-neutral-500:#6b6b6b] [--color-neutral-600:#9a9a9a]',
  '[--color-violet-300:#5f4cfe] [--color-violet-400:#5f4cfe] [--color-violet-500:#5f4cfe] [--color-red-400:#b91c1c] [--color-green-400:#15803d] [--color-amber-300:#a16207] [--color-amber-400:#a16207] [--color-orange-400:#c2410c] [--color-sky-300:#1d4ed8]',
  'dark:[--rp-page:#0c0c0c] dark:[--rp-bar:#0f0f0f] dark:[--rp-card:#181818] dark:[--rp-field:#121212] dark:[--rp-raised:#242424] dark:[--rp-hover:rgb(255_255_255/0.07)] dark:[--rp-picked:#1f1a3a] dark:[--rp-off:#3a3a3a]',
  'dark:[--rp-line:#2a2a2a] dark:[--rp-edge:#363636] dark:[--rp-strong:#555555] dark:[--rp-accent:#5c4df5] dark:[--rp-accent-hover:#6d5ff8]',
  'dark:[--color-neutral-50:#fafafa] dark:[--color-neutral-100:#f5f5f5] dark:[--color-neutral-200:#e5e5e5] dark:[--color-neutral-300:#d4d4d4] dark:[--color-neutral-400:#a1a1a1] dark:[--color-neutral-500:#858585] dark:[--color-neutral-600:#525252]',
  'dark:[--color-violet-300:#a78bfa] dark:[--color-violet-400:#a78bfa] dark:[--color-violet-500:#7c6cf8] dark:[--color-red-400:#f87171] dark:[--color-green-400:#4ade80] dark:[--color-amber-300:#fcd34d] dark:[--color-amber-400:#fbbf24] dark:[--color-orange-400:#fb923c] dark:[--color-sky-300:#7dd3fc]',
  'scheme-light dark:scheme-dark'
].join(' ');

const TONES = {
  primary: 'border-transparent bg-(--rp-accent) text-white hover:bg-(--rp-accent-hover)',
  secondary: 'border-(--rp-edge) bg-(--rp-raised) text-neutral-100 hover:bg-(--rp-hover)',
  outline: 'border-(--rp-edge) bg-transparent text-neutral-100 hover:bg-(--rp-hover)',
  danger:
    'border-red-700/20 bg-red-700 text-white hover:bg-red-800 dark:border-[#7a2c2f] dark:bg-[#561c1b] dark:text-red-100 dark:hover:bg-[#6d2527]',
  success:
    'border-green-700/20 bg-green-700 text-white hover:bg-green-800 dark:border-[#256b3f] dark:bg-[#163c25] dark:text-green-200 dark:hover:bg-[#1d4f2f]',
  ghost: 'border-transparent text-neutral-300 hover:bg-(--rp-hover)'
};
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-violet-500';

export function Button({
  tone = 'secondary',
  busy,
  small,
  className,
  children,
  disabled,
  ...props
}: ComponentProps<'button'> & {
  tone?: keyof typeof TONES;
  busy?: boolean;
  small?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-[3.5px] border font-[450] whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        small ? 'h-7 px-2.5 text-xs' : 'h-9 px-3.5 text-sm @3xl:h-[30px]',
        FOCUS,
        TONES[tone],
        className
      )}
      {...props}
    >
      {busy && <Spinner size={14} />}
      {children}
    </button>
  );
}

export const IconButton = ({
  label,
  className,
  ...props
}: ComponentProps<'button'> & { label: string }): React.JSX.Element => (
  <button
    type='button'
    aria-label={label}
    title={label}
    className={cn(
      'grid size-9 shrink-0 place-items-center rounded-[3.5px] border border-(--rp-line) bg-(--rp-raised) text-neutral-300 transition-colors hover:bg-(--rp-raised) hover:text-neutral-50 disabled:opacity-40',
      FOCUS,
      className
    )}
    {...props}
  />
);

const FIELD =
  'w-full rounded-[3.5px] border border-(--rp-edge) bg-(--rp-field) text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus:border-violet-500 disabled:opacity-50';

export const Input = ({ className, ...props }: ComponentProps<'input'>): React.JSX.Element => (
  <input className={cn(FIELD, 'h-9 px-3', className)} autoComplete='off' {...props} />
);
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>): React.JSX.Element => (
  <textarea className={cn(FIELD, 'px-3 py-2 leading-5', className)} spellCheck={false} {...props} />
);
export function Select({
  className,
  children,
  icon,
  ...props
}: ComponentProps<'select'> & { icon?: ReactNode }): React.JSX.Element {
  return (
    <span className={cn('relative inline-flex min-w-0', className)}>
      {icon && (
        <span className='pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-neutral-400'>
          {icon}
        </span>
      )}
      <select
        className={cn(
          FIELD,
          'h-9 appearance-none truncate pr-8 [&>option]:bg-(--rp-raised)',
          icon ? 'pl-8.5' : 'pl-3'
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        size={15}
        className='pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-neutral-400'
        aria-hidden
      />
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <label className={cn('block', className)}>
      <span className='mb-1.5 block text-[13px] font-medium text-neutral-200'>{label}</span>
      {children}
      {error ? (
        <span role='alert' className='mt-1.5 block text-xs text-red-400'>
          {error}
        </span>
      ) : (
        hint && <span className='mt-1.5 block text-xs text-neutral-500'>{hint}</span>
      )}
    </label>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40',
        FOCUS,
        on ? 'bg-(--rp-accent)' : 'bg-(--rp-off)'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 size-5 rounded-full bg-white transition-[left]',
          on ? 'left-[22px]' : 'left-0.5'
        )}
      />
      {on ? (
        <Check size={12} className='ml-1.5 text-white' aria-hidden />
      ) : (
        <X size={12} className='ml-[27px] text-neutral-400' aria-hidden />
      )}
    </button>
  );
}

export function Checkbox({
  checked,
  onChange,
  children
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <label className='flex cursor-pointer items-center gap-2.5 text-sm text-neutral-200'>
      <input
        type='checkbox'
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className='size-4 shrink-0 accent-violet-600'
      />
      {children}
    </label>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className
}: {
  value: T;
  onChange: (value: T) => void;
  items: { id: T; label: ReactNode }[];
  className?: string;
}): React.JSX.Element {
  return (
    <div
      role='tablist'
      className={cn('no-scrollbar flex gap-7 overflow-x-auto border-b border-(--rp-line)', className)}
    >
      {items.map(({ id, label }) => (
        <button
          key={id}
          type='button'
          role='tab'
          aria-selected={id === value}
          onClick={() => onChange(id)}
          className={cn(
            'shrink-0 border-b-2 py-2.5 text-sm outline-none focus-visible:text-neutral-50',
            id === value
              ? 'border-violet-400 text-violet-300'
              : 'border-transparent text-neutral-300 hover:text-neutral-50'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export const Card = ({ className, ...props }: ComponentProps<'section'>): React.JSX.Element => (
  <section className={cn('rounded-[3.5px] border border-(--rp-line) bg-(--rp-card)', className)} {...props} />
);

/** A page of the console: title row, optional action, then content. */
export function Page({
  title,
  about,
  action,
  children
}: {
  title: ReactNode;
  about?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className='mx-auto w-full max-w-[1360px] px-4 py-5 @5xl:px-8 @5xl:py-7'>
      <header className='mb-5 flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h1 className='text-[21px] leading-7 font-semibold text-neutral-50'>{title}</h1>
          {about && <p className='mt-1 max-w-2xl text-sm text-neutral-400'>{about}</p>}
        </div>
        {action}
      </header>
      {children}
    </div>
  );
}

export function Empty({
  icon,
  title,
  children,
  action
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex flex-col items-center gap-3 rounded-[3.5px] border border-dashed border-(--rp-line) px-6 py-14 text-center'>
      <span className='text-neutral-500'>{icon}</span>
      <h2 className='text-base font-medium text-neutral-100'>{title}</h2>
      {children && <p className='max-w-md text-sm text-neutral-400'>{children}</p>}
      {action}
    </div>
  );
}

const NOTES = {
  info: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200',
  warning:
    'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/80 dark:bg-amber-950/40 dark:text-amber-200',
  error: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/80 dark:bg-red-950/40 dark:text-red-200'
};
export const Note = ({
  tone = 'info',
  children,
  action,
  className
}: {
  tone?: keyof typeof NOTES;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <div
    role={tone === 'error' ? 'alert' : undefined}
    className={cn(
      'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[3.5px] border px-3 py-2.5 text-[13px] leading-5',
      NOTES[tone],
      className
    )}
  >
    <div className='min-w-0 flex-1 basis-56'>{children}</div>
    {action}
  </div>
);

/** `label ------- value`, the console's way of listing facts. */
export const Fact = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='flex min-h-8 items-center gap-2 text-sm'>
    <dt className='shrink-0 text-neutral-400'>{label}</dt>
    <span className='min-w-4 flex-1 border-t border-dashed border-(--rp-edge)' aria-hidden />
    <dd className='min-w-0 text-right break-words text-neutral-100'>{children}</dd>
  </div>
);

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  const copy = async (): Promise<void> => {
    await copyText(text);
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <button
      type='button'
      aria-label={done ? 'Copied' : label}
      title={done ? 'Copied' : label}
      className={cn('grid size-8 shrink-0 place-items-center text-neutral-400 hover:text-neutral-50', FOCUS)}
      onClick={() => void copy()}
    >
      {done ? <Check size={15} className='text-green-400' /> : <Copy size={15} />}
    </button>
  );
}

export const Command = ({ text }: { text: string }): React.JSX.Element => (
  <div className='flex items-center rounded-[4px] border border-(--rp-line) bg-(--rp-raised) font-mono text-[13px]'>
    <span className='self-stretch border-r border-(--rp-line) px-2.5 py-2 text-green-500' aria-hidden>
      $
    </span>
    <code className='thin-scrollbar min-w-0 flex-1 overflow-x-auto px-2.5 py-2 whitespace-nowrap text-neutral-200'>
      {text}
    </code>
    <span className='border-l border-(--rp-line)'>
      <CopyButton text={text} label='Copy command' />
    </span>
  </div>
);

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      fullScreenOnNarrow={wide}
      className={cn(
        THEME,
        'flex w-full flex-col overflow-hidden! rounded-[4.66px] border border-(--rp-line) bg-(--rp-card) font-sans text-neutral-200',
        wide ? 'max-w-3xl' : 'max-w-md'
      )}
      backdropClassName='bg-black/65'
    >
      <header className='flex shrink-0 items-center justify-between border-b border-(--rp-line) py-3 pr-3 pl-5'>
        <h2 className='text-base font-medium text-neutral-50'>{title}</h2>
        <button
          type='button'
          aria-label='Close'
          onClick={onClose}
          className={cn(
            'grid size-8 place-items-center rounded text-neutral-400 hover:text-neutral-50',
            FOCUS
          )}
        >
          <X size={18} />
        </button>
      </header>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-4' onKeyDown={enterSubmits}>
        {children}
      </div>
      {footer && (
        <footer className='flex shrink-0 flex-wrap justify-end gap-2 border-t border-(--rp-line) px-5 py-3'>
          {footer}
        </footer>
      )}
    </Dialog>
  );
}

/** The console's ring gauges with an icon and the figure in the middle. */
export function Gauge({
  value,
  icon,
  label
}: {
  value: number;
  icon: ReactNode;
  label: string;
}): React.JSX.Element {
  const share = Math.max(0, Math.min(100, value)) / 100;
  const arc = 2 * Math.PI * 21 * 0.78;
  return (
    <span
      className='relative grid size-13 shrink-0 place-items-center'
      role='img'
      aria-label={`${label} ${Math.round(value)}%`}
      title={`${label}: ${Math.round(value)}%`}
    >
      <svg viewBox='0 0 52 52' className='absolute inset-0 rotate-[129.6deg]' aria-hidden>
        <circle
          cx='26'
          cy='26'
          r='21'
          fill='none'
          className='stroke-(--rp-edge)'
          strokeWidth='4'
          strokeDasharray={`${arc} 200`}
        />
        <circle
          cx='26'
          cy='26'
          r='21'
          fill='none'
          stroke={share > 0.97 ? '#ef4444' : '#8b5cf6'}
          strokeWidth='4'
          strokeDasharray={`${arc * share} 200`}
          className='transition-[stroke-dasharray] duration-700'
        />
      </svg>
      <span className='mt-0.5 grid grid-cols-1 justify-items-center gap-0.5 text-neutral-400'>
        {icon}
        <span className='text-[11px] leading-none text-neutral-200 tabular-nums'>{Math.round(value)}%</span>
      </span>
    </span>
  );
}

export const CHART_COLOURS =
  '[--chart-1:#a78bfa] [--chart-2:#38bdf8] [--chart-3:#34d399] [--chart-4:#fbbf24] [--chart-5:#f472b6] [--chart-6:#60a5fa] [--chart-7:#fb923c] [--chart-8:#f87171] [--chart-surface:var(--rp-card)]';

export const MENU = {
  className: `${THEME} min-w-48 rounded-[3.5px] border border-(--rp-edge) bg-(--rp-card) py-1 font-sans text-sm text-neutral-200 shadow-[0_8px_28px_rgb(0_0_0/0.3)]`,
  itemClassName: 'px-3 py-2 focus:bg-(--rp-hover) data-[danger=true]:text-red-400',
  dividerClassName: 'my-1 h-px bg-(--rp-edge)'
};
export const PAY: PayWithAppearance = {
  list: 'divide-y divide-(--rp-line) overflow-hidden rounded-[3.5px] border border-(--rp-edge)',
  row: 'px-3 py-2.5 has-focus-visible:bg-(--rp-hover)',
  radio: 'size-4 shrink-0 accent-violet-600',
  title: 'text-sm font-medium text-neutral-100',
  detail: 'text-xs text-neutral-400',
  add: 'flex w-full items-center gap-3 px-3 py-3 text-left text-sm font-medium text-violet-300 hover:bg-(--rp-hover)'
};
export const CARD: CardFormAppearance = {
  label: 'mb-1 block text-[13px] text-neutral-300',
  input:
    'h-9 w-full rounded-[3.5px] border border-(--rp-edge) bg-(--rp-field) px-3 text-sm text-neutral-100 outline-none placeholder:text-neutral-500 focus:border-violet-500',
  inputError: 'border-red-500!',
  error: 'mt-1 text-xs text-red-400',
  button:
    'mt-1 h-9 w-full rounded-[3.5px] bg-(--rp-accent) text-sm font-medium text-white hover:bg-(--rp-accent-hover)',
  note: 'text-xs text-neutral-400'
};
