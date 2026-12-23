import { createContext, use, useId } from 'react';
import cn from 'clsx';
import { ArrowLeft, X } from 'lucide-react';
import { isInstalled, openApp, openUrl } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import { Spinner } from '@/ui/spinner';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';
import type { Agreement } from '@/contracts/agreements';
import type { Ms } from '@/contracts/common';
import type { Firm } from '../engine/state';

/** Which company's console this is, and how to get around in it. Paths are the console's own: '/people'. */
export interface ConsoleContext {
  firm: Firm;
  go: (path: string, options?: { replace?: boolean }) => void;
  back: () => void;
  /** Parts of the current path after the section. */
  rest: string[];
}
export const Console = createContext<ConsoleContext | null>(null);
export function useConsole(): ConsoleContext {
  const value = use(Console);
  if (!value) throw new Error('Used outside a console');
  return value;
}

/** The company's accent, dark or light enough to be read as text. */
export const INK =
  'text-[color-mix(in_oklab,var(--ac)_80%,black)] dark:text-[color-mix(in_oklab,var(--ac-dark)_80%,white)]';
/** Around a drawing whose lines have the colour of the company, 'var(--mark)'. */
export const MARKS = '[--mark:var(--ac)] dark:[--mark:var(--ac-dark)]';
export const QUIET = 'text-[#62666d] dark:text-[#9a9fa8]';
export const LINE = 'border-[#e3e5e9] dark:border-[#2c2f35]';
export const HOVER = 'hover:bg-black/[0.035] dark:hover:bg-white/[0.045]';
const RING = 'outline-none focus-visible:ring-2 focus-visible:ring-[var(--ac)]/60';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: 'main' | 'plain' | 'danger' | 'ghost';
  busy?: boolean;
  icon?: ReactNode;
};
export function Button({
  look = 'plain',
  busy,
  icon,
  children,
  className,
  disabled,
  ...props
}: ButtonProps): React.JSX.Element {
  return (
    <button
      type='button'
      disabled={disabled || busy}
      className={cn(
        'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[5px] px-3 text-[13px] font-medium whitespace-nowrap',
        'transition-colors disabled:cursor-default disabled:opacity-45 @max-[40rem]/console:h-9',
        RING,
        look === 'main' &&
          // The hairline shows where the button is when the company's own colour is as dark as the page.
          'border border-transparent bg-[var(--ac)] text-[var(--ac-on)] enabled:hover:brightness-110 dark:border-white/20',
        look === 'plain' &&
          'border border-[#cfd3d9] bg-white enabled:hover:bg-[#f4f5f7] dark:border-[#3a3e46] dark:bg-[#202227] dark:enabled:hover:bg-[#292c32]',
        look === 'danger' &&
          'border border-[#e3b3b0] bg-white text-[#b3261e] enabled:hover:bg-[#fdf1f0] dark:border-[#5c2f2c] dark:bg-[#202227] dark:text-[#ff9b93] dark:enabled:hover:bg-[#331e1d]',
        look === 'ghost' && cn(INK, 'px-1.5 enabled:hover:underline'),
        className
      )}
      {...props}
    >
      {busy ? <Spinner size={14} /> : icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      className={cn('grid size-9 shrink-0 place-items-center rounded-[5px]', HOVER, RING, className)}
      {...props}
    >
      {children}
    </button>
  );
}

const BOX = cn(
  'w-full rounded-[5px] border border-[#cfd3d9] bg-white px-2.5 text-[13px] placeholder:text-[#8b9099]',
  'outline-none focus:border-[var(--ac)] focus:ring-1 focus:ring-[var(--ac)] dark:border-[#3a3e46] dark:bg-[#17181b]',
  '@max-[29rem]/console:text-[16px]'
);
export function Field({
  label,
  hint,
  error,
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  error?: string;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className='mb-1 block text-[12px] font-medium'>
        {label}
      </label>
      <input id={id} aria-invalid={!!error} className={cn(BOX, 'h-8 @max-[40rem]/console:h-10')} {...props} />
      {(error || hint) && (
        <p className={cn('mt-1 text-[12px]', error ? 'text-[#b3261e] dark:text-[#ff9b93]' : QUIET)}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
export function Area({
  label,
  hidden,
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hidden?: boolean }): React.JSX.Element {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hidden ? 'sr-only' : 'mb-1 block text-[12px] font-medium'}>
        {label}
      </label>
      <textarea id={id} className={cn(BOX, 'block resize-y py-2 leading-[1.45]')} rows={3} {...props} />
    </div>
  );
}
export function Choice({
  label,
  value,
  options,
  onChange,
  hidden,
  className
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  hidden?: boolean;
  className?: string;
}): React.JSX.Element {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hidden ? 'sr-only' : 'mb-1 block text-[12px] font-medium'}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(BOX, 'h-8 pr-7 @max-[40rem]/console:h-10')}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Page({
  title,
  sub,
  actions,
  parent,
  wide,
  children
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  /** Shown above the title on detail pages. */
  parent?: { label: string; path: string };
  wide?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const { go } = useConsole();
  return (
    <div
      className={cn(
        'mx-auto w-full px-4 pt-4 pb-10 @3xl/console:px-7 @3xl/console:pt-6',
        !wide && 'max-w-[1120px]'
      )}
    >
      {parent && (
        <button
          type='button'
          onClick={() => go(parent.path)}
          className={cn(
            'mb-2 -ml-1 inline-flex h-7 items-center gap-1 rounded px-1 text-[12px]',
            QUIET,
            HOVER
          )}
        >
          <ArrowLeft size={14} />
          {parent.label}
        </button>
      )}
      <header className='mb-4 flex flex-wrap items-start gap-x-4 gap-y-2.5'>
        <div className='min-w-0 flex-1 basis-60'>
          <h1 className='text-[19px] leading-6 font-semibold tracking-[-0.01em] text-balance'>{title}</h1>
          {sub && <div className={cn('mt-0.5 text-[13px]', QUIET)}>{sub}</div>}
        </div>
        {actions && <div className='flex flex-wrap gap-2'>{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Block({
  title,
  aside,
  children,
  className,
  flush
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Content brings its own padding: tables and lists. */
  flush?: boolean;
}): React.JSX.Element {
  return (
    <section className={cn('min-w-0 rounded-[7px] border bg-white dark:bg-[#1a1c20]', LINE, className)}>
      {title && (
        <div className={cn('flex min-h-10 items-center gap-3 border-b px-3.5 py-1.5', LINE)}>
          <h2 className='min-w-0 flex-1 text-[13px] font-semibold'>{title}</h2>
          {aside && <div className='shrink-0 [&>button]:-mr-2'>{aside}</div>}
        </div>
      )}
      <div className={flush ? '' : 'p-3.5'}>{children}</div>
    </section>
  );
}

const TONE = {
  plain: 'bg-[#eceef1] text-[#41464e] dark:bg-[#2b2e34] dark:text-[#c3c7ce]',
  good: 'bg-[#ddf3e4] text-[#146c37] dark:bg-[#163423] dark:text-[#7fdaa0]',
  warn: 'bg-[#fdefc8] text-[#7c5200] dark:bg-[#392c0e] dark:text-[#f0c865]',
  bad: 'bg-[#fbe1df] text-[#a02018] dark:bg-[#3d1d1b] dark:text-[#ffa39b]',
  accent:
    'bg-[color-mix(in_oklab,var(--ac)_14%,white)] text-[color-mix(in_oklab,var(--ac)_75%,black)] dark:bg-[color-mix(in_oklab,var(--ac)_26%,#1a1c20)] dark:text-[color-mix(in_oklab,var(--ac)_45%,white)]'
};
export type Tone = keyof typeof TONE;
export function Badge({ tone = 'plain', children }: { tone?: Tone; children: ReactNode }): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-[4px] px-1.5 text-[11.5px] font-medium whitespace-nowrap',
        TONE[tone]
      )}
    >
      {children}
    </span>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }): React.JSX.Element {
  return (
    <div className={cn('px-4 py-8 text-center text-[13px] text-pretty', QUIET)}>
      <div className='mx-auto max-w-[46ch]'>{children}</div>
      {action && <div className='mt-3 flex justify-center'>{action}</div>}
    </div>
  );
}

export function Tabs({
  items,
  value,
  onChange,
  label
}: {
  items: { id: string; label: string; count?: number }[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div role='tablist' aria-label={label} className={cn('mb-4 flex gap-5 overflow-x-auto border-b', LINE)}>
      {items.map((item) => (
        <button
          key={item.id}
          type='button'
          role='tab'
          aria-selected={item.id === value}
          onClick={() => onChange(item.id)}
          className={cn(
            '-mb-px flex h-9 shrink-0 items-center gap-1.5 border-b-2 text-[13px] font-medium outline-none focus-visible:underline',
            item.id === value
              ? cn('border-[var(--ac)] dark:border-[var(--ac-dark)]', INK)
              : cn('border-transparent', QUIET)
          )}
        >
          {item.label}
          {!!item.count && <span className='text-[12px] tabular-nums opacity-70'>{item.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** One row of a list that opens something. */
/** Day, month and year without the hour. */
export const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

export function Row({
  onClick,
  children,
  current,
  className
}: {
  onClick?: () => void;
  children: ReactNode;
  current?: boolean;
  className?: string;
}): React.JSX.Element {
  const look = cn(
    'flex w-full min-w-0 items-center gap-3 border-b px-3.5 py-2 text-left text-[13px] last:border-b-0',
    LINE,
    current && 'bg-[color-mix(in_oklab,var(--ac)_9%,transparent)]',
    className
  );
  return onClick ? (
    <button
      type='button'
      onClick={onClick}
      aria-current={current || undefined}
      className={cn(
        look,
        !current && HOVER,
        'outline-none focus-visible:ring-2 focus-visible:ring-[var(--ac)]/60 focus-visible:ring-inset'
      )}
    >
      {children}
    </button>
  ) : (
    <div className={look}>{children}</div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'w-[480px]'
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: string;
}): React.JSX.Element {
  const { firm } = useConsole();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label={title}
      fullScreenOnNarrow
      style={accentOf(firm.accent)}
      className={cn(
        'flex flex-col rounded-lg bg-white font-sans text-[13px] text-[#1b1d21] shadow-2xl @container/console dark:bg-[#1a1c20] dark:text-[#e8eaed]',
        size
      )}
    >
      <div className={cn('flex h-12 shrink-0 items-center gap-2 border-b pr-1.5 pl-4', LINE)}>
        <h2 className='flex-1 truncate text-[14px] font-semibold'>{title}</h2>
        <IconButton label='Close' onClick={onClose}>
          <X size={17} />
        </IconButton>
      </div>
      <div className='min-h-0 flex-1 space-y-3.5 overflow-y-auto p-4'>{children}</div>
      {footer && (
        <div className={cn('flex shrink-0 justify-end gap-2 border-t px-4 py-3', LINE)}>{footer}</div>
      )}
    </Dialog>
  );
}

/** White or black, whichever can be read on the accent. */
export function accentOf(accent: string): React.CSSProperties {
  const value = parseInt(accent.slice(1), 16);
  const parts = [value >> 16, (value >> 8) & 255, value & 255];
  const lightOf = (colour: number[]): number => {
    const [r, g, b] = colour.map((c) => {
      const x = c / 255;
      return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  // A company whose colour is nearly black would have invisible lines and words on a dark page.
  let seen = parts;
  for (let white = 0.1; lightOf(seen) < 0.22 && white < 1; white += 0.1)
    seen = parts.map((c) => c + (255 - c) * white);
  return {
    '--ac': accent,
    '--ac-on': lightOf(parts) > 0.32 ? '#101114' : '#ffffff',
    '--ac-dark': `rgb(${seen.map(Math.round).join(' ')})`
  } as React.CSSProperties;
}

/** Runs something that needs Claude and says so in plain words when it cannot. */
export const problemText = (error: unknown): string => {
  const problem = (error as { problem?: string })?.problem;
  return problem === 'no_key'
    ? 'Nobody can answer while Claude is not connected. Add a key in Settings.'
    : problem === 'budget'
      ? 'The daily budget for Claude is used up. Try again tomorrow or raise it in Settings.'
      : problem === 'refused'
        ? 'Nobody wanted to answer that.'
        : 'No answer came through. Try again.';
};

/** Like the link in the mail: the app when it is there, otherwise the website. */
export function openPapers({ id, status }: Pick<Agreement, 'id' | 'status'>): void {
  const path = `/${status === 'offered' ? 'sign' : 'agreements'}/${id}`;
  if (isInstalled('docusign')) openApp('docusign', path);
  else openUrl(`https://account.docusign.com${path}`);
}
